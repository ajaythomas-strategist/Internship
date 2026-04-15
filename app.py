from flask import Flask, request, jsonify, send_from_directory
from datetime import datetime
import os
import gsheets_db as db

app = Flask(__name__, static_folder='static', static_url_path='')

db.init_db()

def current_time():
    return datetime.now().strftime("%Y-%m-%d %H:%M:%S")

@app.route('/')
def index():
    return send_from_directory('static', 'index.html')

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
        'Role': 'Intern',
        'Status': 'Pending',
        'SupervisorID': ''
    })
    return jsonify({"message": "Signup successful. Waiting for approval."}), 201

@app.route('/api/login', methods=['POST'])
def login():
    data = request.get_json()
    user = db.fetch_one('Users', 'Identifier', data.get('identifier'))
    if user and str(user['Password']) == str(data.get('password')):
        if user['Status'] != 'Approved':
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
    logs = db.fetch_many('AttendanceLogs', 'UserID', user_id)
    if not logs:
        return jsonify({"status": "Clocked Out", "last_action": "None"}), 200
    
    logs.sort(key=lambda x: x['Timestamp'])
    last_log = logs[-1]
    
    # Map actions to states
    status = "Clocked Out"
    if last_log['Action'] in ['Clock In', 'End Break']:
        status = "Clocked In"
    elif last_log['Action'] == 'Start Break':
        status = "On Break"
        
    return jsonify({"status": status, "last_action": last_log['Action']}), 200

@app.route('/api/pending-users', methods=['GET'])
def pending_users():
    if request.args.get('role') not in ['Admin', 'Supervisor']: return jsonify({"error": "Unauthorized"}), 403
    users = [{"id": u['UserID'], "name": u['Name'], "identifier": u['Identifier'], "role": u['Role'], "status": u['Status']} for u in db.fetch_many('Users', 'Status', 'Pending')]
    return jsonify(users), 200

@app.route('/api/users/<user_id>/status', methods=['POST'])
def update_status(user_id):
    data = request.get_json()
    if data.get('role') not in ['Admin', 'Supervisor']: return jsonify({"error": "Unauthorized"}), 403
    if db.update_row('Users', 'UserID', user_id, {'Status': data.get('status')}): return jsonify({"message": "OK"}), 200
    return jsonify({"error": "User not found"}), 404

# --- Admin specific ---
@app.route('/api/admin/interns/bulk-action', methods=['POST'])
def bulk_action_interns():
    data = request.get_json()
    if data.get('admin_role') != 'Admin': return jsonify({"error": "Unauthorized"}), 403
    intern_ids = data.get('intern_ids', [])
    action = data.get('action')
    
    if action == 'assign_supervisor':
        sup_id = data.get('supervisor_id')
        for i_id in intern_ids:
            db.update_row('Users', 'UserID', i_id, {'SupervisorID': sup_id})
    elif action == 'add_group':
        group_id = data.get('group_id')
        for i_id in intern_ids:
            if not next((m for m in db.fetch_many('GroupMembers', 'GroupID', group_id) if str(m['InternID']) == str(i_id)), None):
                db.insert_row('GroupMembers', {'GroupID': group_id, 'InternID': i_id})
    elif action == 'delete':
        for i_id in intern_ids:
            db.update_row('Users', 'UserID', i_id, {'Status': 'Inactive'})
            
    return jsonify({"message": "Bulk action completed"}), 200

@app.route('/api/admin/supervisors', methods=['POST', 'GET'])
def manage_supervisors():
    if request.method == 'POST':
        data = request.get_json()
        if data.get('admin_role') != 'Admin': return jsonify({"error": "Unauthorized"}), 403
        if db.fetch_one('Users', 'Identifier', data.get('identifier')): return jsonify({"error": "User already exists"}), 409
        db.insert_row('Users', {
            'UserID': db.generate_id('Users', 'UserID'), 'Name': data.get('name', 'Supervisor'), 'Identifier': data.get('identifier'),
            'Password': data.get('password'), 'Role': 'Supervisor', 'Status': 'Approved', 'SupervisorID': ''
        })
        return jsonify({"message": "Supervisor created"}), 201
    
    # GET: Return all supervisors
    sups = [{"id": u['UserID'], "name": u['Name'], "identifier": u['Identifier']} for u in db.fetch_many('Users', 'Role', 'Supervisor')]
    return jsonify(sups), 200

@app.route('/api/admin/roster', methods=['GET'])
def get_roster():
    if request.args.get('role') != 'Admin': return jsonify({"error": "Unauthorized"}), 403
    supervisors = [{"id": u['UserID'], "name": u['Name'], "identifier": u['Identifier']} for u in db.fetch_many('Users', 'Role', 'Supervisor') if u['Status'] == 'Approved']
    interns = [{"id": u['UserID'], "name": u['Name'], "identifier": u['Identifier'], "supervisor_id": u['SupervisorID']} for u in db.fetch_many('Users', 'Role', 'Intern') if u['Status'] == 'Approved']
    return jsonify({"supervisors": supervisors, "interns": interns}), 200

# === 3. Reports & Analytics ===
@app.route('/api/admin/reports', methods=['GET'])
def get_reports():
    role = request.args.get('role')
    user_id = request.args.get('user_id') # Admin/Supervisor ID
    target_intern_id = request.args.get('intern_id') # For drilldown
    start_date = request.args.get('start_date')
    end_date = request.args.get('end_date')

    if role not in ['Admin', 'Supervisor']: return jsonify({"error": "Unauthorized"}), 403

    all_users = db.fetch_all('Users')
    interns = [u for u in all_users if u['Role'] == 'Intern' and u['Status'] == 'Approved']
    
    # Filter interns for supervisors
    if role == 'Supervisor':
        interns = [u for u in interns if str(u.get('SupervisorID')) == str(user_id)]
    
    intern_ids = [str(u['UserID']) for u in interns]
    
    # Global Metrics
    report = {
        "total_interns": len(interns),
        "total_supervisors": len([u for u in all_users if u['Role'] == 'Supervisor']),
        "working_days": 0,
        "total_hours": 0,
        "break_hours": 0,
        "total_leaves": 0,
        "intern_list": []
    }

    # Data Fetching
    attendance_logs = db.fetch_all('AttendanceLogs')
    task_logs = db.fetch_all('TaskLogs')
    task_assignments = db.fetch_all('TaskAssignment')
    leaves = db.fetch_all('Leaves')

    # Filtering data by date and intern context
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
        
        # Simple session calculation: Clock In -> Clock Out
        # And Break logic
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
            "leaves": u_leaves,
            "tasks_done": len(u_tasks)
        })

    # 2. Leaves
    report["total_leaves"] = len([l for l in leaves if str(l['UserID']) in intern_ids and in_range(l['Date']) and l['Status'] == 'Approved'])

    # 3. Drilldown Logic
    if target_intern_id:
        drill = { "attendance": [], "tasks": [] }
        # Detailed Attendance
        u_logs = sorted(user_attendance_map.get(target_intern_id, []), key=lambda x: x['Timestamp'])
        day_sessions = {}
        for l in u_logs:
            d = l['Timestamp'].split(' ')[0]
            if d not in day_sessions: day_sessions[d] = {"in": "-", "out": "-", "total": 0}
            if l['Action'] == 'Clock In': day_sessions[d]["in"] = l['Timestamp'].split(' ')[1]
            elif l['Action'] == 'Clock Out': 
                day_sessions[d]["out"] = l['Timestamp'].split(' ')[1]
                # find start
                start = next((x['Timestamp'] for x in u_logs if x['Timestamp'].startswith(d) and x['Action'] == 'Clock In'), None)
                if start: day_sessions[d]["total"] = round(calculate_duration(start, l['Timestamp']) / 3600, 1)
        
        for d, vals in day_sessions.items():
            drill["attendance"].append({"date": d, "in": vals["in"], "out": vals["out"], "total": vals["total"]})
        
        # Detailed Tasks
        u_tasks = [a for a in task_assignments if str(a['AssignedTo']) == target_intern_id]
        for a in u_tasks:
            tm = db.fetch_one('TaskMaster', 'TaskID', str(a['TaskID']))
            if tm:
                # Sum duration from logs
                dur = sum(int(l.get('Duration', 0)) for l in task_logs if str(l['TaskID']) == str(a['TaskID']) and str(l['UserID']) == target_intern_id)
                drill["tasks"].append({"title": tm['TaskName'], "status": a['Status'], "duration": round(dur / 3600, 1)})
        
        report["drilldown"] = drill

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

@app.route('/api/supervisor/groups/<group_id>/members', methods=['POST'])
def add_group_members(group_id):
    for i_id in request.get_json().get('intern_ids', []):
        if not next((m for m in db.fetch_many('GroupMembers', 'GroupID', group_id) if str(m['InternID']) == str(i_id)), None):
            db.insert_row('GroupMembers', {'GroupID': group_id, 'InternID': i_id})
    return jsonify({"message": "Members added"}), 200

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
    db.insert_row('AttendanceLogs', {'LogID': db.generate_id('AttendanceLogs', 'LogID'), 'UserID': user_id, 'Action': action, 'Timestamp': timestamp, 'Latitude': data.get('lat', ''), 'Longitude': data.get('lng', '')})
    
    running_task_log = get_running_task(user_id)
    if action == 'BreakStart' and running_task_log:
        db.update_row('TaskLogs', 'LogID', running_task_log['LogID'], {'EndTime': timestamp, 'Duration': calculate_duration(running_task_log['StartTime'], timestamp), 'Status': 'Paused'})
        db.update_row('TaskAssignment', 'TaskID', running_task_log['TaskID'], {'Status': 'Paused'})
    elif action == 'BreakEnd':
        paused_logs = [l for l in db.fetch_many('TaskLogs', 'UserID', user_id) if l['Status'] == 'Paused']
        if paused_logs:
            last_paused = paused_logs[-1]
            db.insert_row('TaskLogs', {'LogID': db.generate_id('TaskLogs', 'LogID'), 'TaskID': last_paused['TaskID'], 'UserID': user_id, 'StartTime': timestamp, 'EndTime': '', 'Duration': 0, 'Status': 'Running', 'AttemptNo': last_paused['AttemptNo']})
            db.update_row('TaskAssignment', 'TaskID', last_paused['TaskID'], {'Status': 'Running'})
    elif action == 'ClockOut' and running_task_log:
        db.update_row('TaskLogs', 'LogID', running_task_log['LogID'], {'EndTime': timestamp, 'Duration': calculate_duration(running_task_log['StartTime'], timestamp), 'Status': 'Paused'})
        db.update_row('TaskAssignment', 'TaskID', running_task_log['TaskID'], {'Status': 'Paused'})
    return jsonify({"message": f"Successfully logged {action}"}), 201

@app.route('/api/attendance/history', methods=['GET'])
def get_attendance():
    logs = db.fetch_many('AttendanceLogs', 'UserID', request.args.get('user_id'))
    out = [{"timestamp": l['Timestamp'], "action": l['Action'], "lat": float(l['Latitude']) if l['Latitude'] else None, "lng": float(l['Longitude']) if l['Longitude'] else None} for l in logs]
    out.sort(key=lambda x: x['timestamp'], reverse=True)
    return jsonify(out), 200

# === 5. Task Management System ===
@app.route('/api/supervisor/tasks', methods=['POST'])
def assign_task():
    data = request.get_json()
    task_id = data.get('task_id')
    if not task_id:
        task_id = db.generate_id('TaskMaster', 'TaskID')
        db.insert_row('TaskMaster', {'TaskID': task_id, 'TaskName': data.get('title'), 'Description': data.get('description', ''), 'ExpectedTime': ''})
    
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
    
    tasks = db.fetch_many('TaskAssignment', 'AssignedTo', intern_id)
    out = []
    
    now = datetime.now()
    
    for a in tasks:
        tm = db.fetch_one('TaskMaster', 'TaskID', str(a.get('TaskID', '')))
        if not tm: continue
        
        # Filter by Status
        if status_filter and status_filter != 'all' and a['Status'] != status_filter: continue
        
        # Filter by Type
        t_type = tm.get('TaskType', 'Regular')
        if type_filter and type_filter != 'all' and t_type != type_filter: continue
        
        # Filter by Date (Next 5 Days excludes Office Work)
        deadline_str = a.get('Deadline', '')
        if date_range == '5days':
            if t_type == 'Office' : continue # Exclude Office Work per requirement
            if not deadline_str: continue
            try:
                deadline_dt = datetime.strptime(deadline_str, "%Y-%m-%d")
                days_diff = (deadline_dt - now).days
                if days_diff < 0 or days_diff > 5: continue
            except: continue
            
        out.append({
            "id": a['TaskID'], "assignment_id": a['AssignmentID'],
            "title": tm['TaskName'], "description": tm['Description'],
            "status": a['Status'], "assigned_by": a['AssignedBy'],
            "deadline": deadline_str, "type": t_type, 
            "notes": tm.get('Notes', ''), 
            "subtasks": tm.get('Subtasks', '[]')
        })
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
    
    if role in ['Admin', 'Supervisor']:
        # Fetch leaves for all interns or specific supervisor's interns
        all_leaves = db.fetch_all('Leaves')
        all_users = db.fetch_all('Users')
        out = []
        for l in all_leaves:
            user = next((u for u in all_users if str(u['UserID']) == str(l['UserID'])), None)
            if not user: continue
            if role == 'Supervisor' and str(user.get('SupervisorID')) != str(uid): continue
            out.append({"id": l['LeaveID'], "user_name": user['Name'], "date": l['Date'], "status": l['Status'], "reason": l['Reason']})
        return jsonify(out), 200
        
    return jsonify([ {"date": l['Date'], "status": l['Status'], "reason": l['Reason']} for l in db.fetch_many('Leaves', 'UserID', uid) ]), 200

@app.route('/api/leaves/<leave_id>/status', methods=['POST'])
def update_leave_status(leave_id):
    data = request.get_json()
    if data.get('role') not in ['Admin', 'Supervisor']: return jsonify({"error": "Unauthorized"}), 403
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
@app.route('/api/calendar', methods=['GET'])
def get_calendar():
    user_id = request.args.get('user_id')
    date_filter = request.args.get('date') # YYYY-MM-DD
    
    tasks = db.fetch_many('TaskAssignment', 'AssignedTo', user_id)
    leaves = db.fetch_many('Leaves', 'UserID', user_id)
    events = []
    
    for t in tasks:
        tm = db.fetch_one('TaskMaster', 'TaskID', str(t['TaskID']))
        if tm:
            deadline_date = t.get('Deadline', 'N/A')
            if date_filter and not deadline_date.startswith(date_filter):
                continue
            
            events.append({
                "title": tm['TaskName'], 
                "date": deadline_date, 
                "time": tm.get('ExpectedTime', ''),
                "type": "task",
                "status": t.get('Status', 'Pending')
            })
            
    for l in leaves:
        if date_filter and not l['Date'].startswith(date_filter):
            continue
        events.append({"title": f"Leave ({l['Status']})", "date": l['Date'], "type": "leave"})
        
    return jsonify(events), 200

# === 9. Chat (Messaging) ===
@app.route('/api/chat/contacts', methods=['GET'])
def get_chat_contacts():
    user_id = request.args.get('user_id')
    user = db.fetch_one('Users', 'UserID', user_id)
    if not user: return jsonify([]), 404
    
    # Simple logic: users can talk to their group members and their supervisor/interns
    contacts = []
    if user['Role'] == 'Intern':
        sup = db.fetch_one('Users', 'UserID', user['SupervisorID'])
        if sup: contacts.append({"id": sup['UserID'], "name": sup['Name'], "type": "user", "avatar": sup['Name'][:2].upper()})
    elif user['Role'] == 'Supervisor':
        interns = db.fetch_many('Users', 'SupervisorID', user_id)
        for i in interns: contacts.append({"id": i['UserID'], "name": i['Name'], "type": "user", "avatar": i['Name'][:2].upper()})
    
    # Add groups
    groups = db.fetch_many('Groups', 'SupervisorID', user['SupervisorID'] if user['Role']=='Intern' else user_id)
    for g in groups:
        contacts.append({"id": f"g{g['GroupID']}", "name": g['Name'], "type": "group", "avatar": g['Name'][:2].upper()})
    
    return jsonify(contacts), 200

@app.route('/api/chat/messages', methods=['GET', 'POST'])
def chat_messages():
    if request.method == 'POST':
        data = request.get_json()
        db.insert_row('Messages', {
            'MessageID': db.generate_id('Messages', 'MessageID'),
            'SenderID': data.get('sender_id'),
            'ReceiverID': data.get('receiver_id', ''),
            'GroupID': data.get('group_id', ''),
            'Message': data.get('text'),
            'Timestamp': current_time(),
            'FileLink': data.get('file_link', '')
        })
        return jsonify({"message": "Sent"}), 201
    
    # Fetch for specific conversation
    sid = request.args.get('user_id')
    rid = request.args.get('other_id')
    gid = request.args.get('group_id')
    all_msgs = db.fetch_all('Messages')
    if gid:
        filtered = [m for m in all_msgs if str(m.get('GroupID')) == str(gid)]
    else:
        filtered = [m for m in all_msgs if (str(m.get('SenderID')) == str(sid) and str(m.get('ReceiverID')) == str(rid)) or (str(m.get('SenderID')) == str(rid) and str(m.get('ReceiverID')) == str(sid))]
    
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
    port = int(os.environ.get("PORT", 3000))
    app.run(debug=True, host='0.0.0.0', port=port)

if __name__ == '__main__':
    port = int(os.environ.get("PORT", 3000))
    app.run(debug=True, host='0.0.0.0', port=port)
