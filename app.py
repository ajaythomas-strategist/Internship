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
    data = request.get_json()
    photo_url = data.get('photo_url', '')
    if db.update_row('Users', 'UserID', user_id, {'ProfilePhoto': photo_url}):
        return jsonify({"message": "Profile photo updated successfully"}), 200
    return jsonify({"error": "User not found"}), 404

# === 2. Role Management & Approval ===
@app.route('/api/pending-users', methods=['GET'])
def pending_users():
    if request.args.get('role') not in ['Admin', 'Supervisor']: return jsonify({"error": "Unauthorized"}), 403
    users = [{"id": u['UserID'], "identifier": u['Identifier'], "role": u['Role'], "status": u['Status']} for u in db.fetch_many('Users', 'Status', 'Pending')]
    return jsonify(users), 200

@app.route('/api/users/<user_id>/status', methods=['POST'])
def update_status(user_id):
    data = request.get_json()
    if data.get('role') not in ['Admin', 'Supervisor']: return jsonify({"error": "Unauthorized"}), 403
    if db.update_row('Users', 'UserID', user_id, {'Status': data.get('status')}): return jsonify({"message": "OK"}), 200
    return jsonify({"error": "User not found"}), 404

# --- Admin specific ---
@app.route('/api/admin/supervisors', methods=['POST'])
def create_supervisor():
    data = request.get_json()
    if data.get('admin_role') != 'Admin': return jsonify({"error": "Unauthorized"}), 403
    if db.fetch_one('Users', 'Identifier', data.get('identifier')): return jsonify({"error": "User already exists"}), 409
    db.insert_row('Users', {
        'UserID': db.generate_id('Users', 'UserID'), 'Name': data.get('name', 'Supervisor'), 'Identifier': data.get('identifier'),
        'Password': data.get('password'), 'Role': 'Supervisor', 'Status': 'Approved', 'SupervisorID': ''
    })
    return jsonify({"message": "Supervisor created"}), 201

@app.route('/api/admin/roster', methods=['GET'])
def get_roster():
    if request.args.get('role') != 'Admin': return jsonify({"error": "Unauthorized"}), 403
    supervisors = [{"id": u['UserID'], "identifier": u['Identifier']} for u in db.fetch_many('Users', 'Role', 'Supervisor') if u['Status'] == 'Approved']
    interns = [{"id": u['UserID'], "identifier": u['Identifier'], "supervisor_id": u['SupervisorID']} for u in db.fetch_many('Users', 'Role', 'Intern') if u['Status'] == 'Approved']
    return jsonify({"supervisors": supervisors, "interns": interns}), 200

@app.route('/api/admin/interns/<intern_id>/assign', methods=['POST'])
def assign_supervisor(intern_id):
    if request.get_json().get('admin_role') != 'Admin': return jsonify({"error": "Unauthorized"}), 403
    if db.update_row('Users', 'UserID', intern_id, {'SupervisorID': request.get_json().get('supervisor_id')}): return jsonify({"message": "OK"}), 200
    return jsonify({"error": "Intern not found"}), 404

# === 3. Group Management ===
@app.route('/api/supervisor/groups', methods=['GET', 'POST'])
def manage_groups():
    if request.method == 'POST':
        data = request.get_json()
        db.insert_row('Groups', {'GroupID': db.generate_id('Groups', 'GroupID'), 'Name': data.get('name'), 'SupervisorID': data.get('supervisor_id')})
        return jsonify({"message": "Group created"}), 201
    out = []
    for g in db.fetch_many('Groups', 'SupervisorID', request.args.get('supervisor_id')):
        gw = {"id": g['GroupID'], "name": g['Name'], "members": []}
        for (m) in db.fetch_many('GroupMembers', 'GroupID', str(g['GroupID'])):
            u = db.fetch_one('Users', 'UserID', str(m['InternID']))
            if u: gw['members'].append({"id": u['UserID'], "identifier": u['Identifier']})
        out.append(gw)
    return jsonify(out), 200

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
    out = []
    for a in db.fetch_many('TaskAssignment', 'AssignedTo', request.args.get('intern_id')):
        task_master = db.fetch_one('TaskMaster', 'TaskID', str(a.get('TaskID', '')))
        if task_master: out.append({"id": a['TaskID'], "title": task_master['TaskName'], "description": task_master['Description'], "status": a['Status'], "assigned_by": a['AssignedBy']})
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
    return jsonify([ {"date": l['Date'], "status": l['Status'], "reason": l['Reason']} for l in db.fetch_many('Leaves', 'UserID', request.args.get('user_id')) ]), 200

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
    tasks = db.fetch_many('TaskAssignment', 'AssignedTo', user_id)
    leaves = db.fetch_many('Leaves', 'UserID', user_id)
    events = []
    for t in tasks:
        tm = db.fetch_one('TaskMaster', 'TaskID', str(t['TaskID']))
        if tm: events.append({"title": f"Task: {tm['TaskName']}", "date": t.get('Deadline', 'N/A'), "type": "task"})
    for l in leaves:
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
            'Type': data.get('type', 'Alert'), 'TargetRole': data.get('role', 'All'),
            'CreatedBy': data.get('user_id'), 'Timestamp': current_time()
        })
        return jsonify({"message": "Notification broadcasted"}), 201
    
    all_notifs = db.fetch_all('Notifications')
    # Simple: return all for now
    return jsonify(all_notifs[::-1]), 200

if __name__ == '__main__':
    port = int(os.environ.get("PORT", 3000))
    app.run(debug=True, host='0.0.0.0', port=port)
